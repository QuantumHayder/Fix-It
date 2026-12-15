Feature: Verify 'Home' link navigates to correct page
  Scenario: Verify 'Home' link navigates to correct page
    Given I am on the page
    When I click the 'Home' link
    Then I should be redirected to 'https://automationexercise.com/'