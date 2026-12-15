Feature: Verify 'Signup / Login' link navigates to correct page
  Scenario: Verify 'Signup / Login' link navigates to correct page
    Given I am on the page
    When I click the 'Signup / Login' link
    Then I should be on the 'Login' page with the URL 'https://automationexercise.com/login'